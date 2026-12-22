/* v2.48 — the season format switch. Two formats, one seasons.format column; BASIC is the league
   standard, FULL is on the shelf. Pins: the client's CG.FORMAT_RULES equals the database's
   format_rules() (as recorded in sql/2026-09-15-season-format.sql); every reader goes through the
   format (no stray 17 / 40M / 6-goalie literals); the rulebook's basic text and its shelved full
   variants; the pure renderer that builds Appendix A; the fifteen-round pay scale; the Seasons
   editor's format select and defaults; the Season 1 calendar the book states.
   Run: node tools/season-format.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const live = R("src/live/part_live.js"), hub = R("src/live/part6_hub.js"), pub2 = R("src/live/part5b_public2.js"),
      pub = R("src/live/part5a_public.js"), content = R("src/live/part3_content.js"), sql = R("sql/2026-09-15-season-format.sql");
let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

console.log("— one table, two formats, client and database agree");
const ctx = { console, Math, Object, Array, String, Number, Boolean, JSON, Infinity, parseInt, parseFloat };
ctx.window = ctx; ctx.globalThis = ctx; ctx.CG = {}; vm.createContext(ctx);
const fmtBlock = live.slice(live.indexOf("CG.FORMAT_RULES = {"), live.indexOf("CG.GROUP_NAME = {"));
A("the format block exists in part_live.js", fmtBlock.length > 500);
vm.runInContext(fmtBlock, ctx);
const CG = ctx.CG;
const dbRules = {};
for (const f of ["basic", "full"]) {
  /* the literal ends at the closing brace right before ::jsonb — the quota object nests one level */
  /* the migration file records every version of the table — the LAST literal is the one in force */
  const all = [...sql.matchAll(new RegExp('\\{"format":"' + f + '"[\\s\\S]*?\\}\'::jsonb', 'g'))];
  const m = all.length ? all[all.length - 1] : null;
  A("the SQL records the " + f + " rules", !!m);
  /* v4.52: a later record may patch the live format_rules by exact anchor ($a$ old $b$ new, the anchored-patch tables of
     CLAUDE.md step 3); every such patch whose anchor is in this literal is applied in record order, so the comparison is
     with the function as it stands, not as it was first written */
  let lit = m ? m[0] : "";
  fs.readdirSync(path.join(__dirname, "..", "sql")).filter((x) => x.endsWith(".sql") && x > "2026-09-15-season-format.sql").sort().forEach((x) => {
    for (const p of R("sql/" + x).matchAll(/\(\d+, 'public\.format_rules\(text\)',\s*\$a\$([\s\S]*?)\$a\$,\s*\$b\$([\s\S]*?)\$b\$\)/g)) if (lit.indexOf(p[1]) >= 0) lit = lit.replace(p[1], p[2]);
  });
  if (m) dbRules[f] = JSON.parse(lit.slice(0, -"'::jsonb".length).replace(/\s+/g, ""));
}
for (const f of ["basic", "full"]) {
  const a = CG.FORMAT_RULES[f], b = dbRules[f] || {};
  const keys = Object.keys(a).sort();
  A(f + ": the client and database key sets match", JSON.stringify(keys) === JSON.stringify(Object.keys(b).sort()), JSON.stringify(Object.keys(b).sort()));
  A(f + ": every value matches", keys.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k])), keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(","));
}
/* v4.52 (commissioner, 2026-11-17): the floor is six games ("that is how many games it takes to generate a more accurate
   player rating"); it was sixteen (v2.67, then v4.01's 30% of fifty-four) */
A("basic is the standard: 15 = 7 F / 5 D / 3 G (v3.64), camp of 10 (v3.58), everyone 6 a week (camp 3), 4 a series, 6-GP floor (v4.52), $50M, 6 weeks, deadline week 4, 15 snake rounds, 1-season deals, no extensions/rights/picks/pre-season/FA, top 3, best of 7",
  CG.FORMAT_RULES.basic.roster_max === 15 && CG.FORMAT_RULES.basic.lines === null && CG.FORMAT_RULES.basic.flex === null && CG.FORMAT_RULES.basic.quota.F === 7 && CG.FORMAT_RULES.basic.quota.D === 5 && CG.FORMAT_RULES.basic.quota.G === 3 &&
  CG.FORMAT_RULES.basic.camp_max === 10 && CG.FORMAT_RULES.basic.cap_skater === 6 && CG.FORMAT_RULES.basic.cap_camp === 3 && CG.FORMAT_RULES.basic.series_cap === 4 && CG.FORMAT_RULES.basic.playoff_min_gp === 12 && /* v5.34: twelve */
  CG.FORMAT_RULES.basic.salary_cap === 50000000 && CG.FORMAT_RULES.basic.weeks === 6 &&
  CG.FORMAT_RULES.basic.trade_deadline_week === 4 && CG.FORMAT_RULES.basic.draft_rounds === 15 && CG.FORMAT_RULES.basic.draft_snake === true && CG.FORMAT_RULES.basic.max_contract_years === 1 &&
  !CG.FORMAT_RULES.basic.extensions && !CG.FORMAT_RULES.basic.rights && !CG.FORMAT_RULES.basic.pick_trades && !CG.FORMAT_RULES.basic.preseason && !CG.FORMAT_RULES.basic.fa_window &&
  CG.FORMAT_RULES.basic.playoff_per_div === 3 && CG.FORMAT_RULES.basic.playoff_best_of === 7 && CG.FORMAT_RULES.basic.cap_goalie === 6);
A("full is the shelf: 17 = 9/6/2, $40M, 8 weeks, deadline week 6, 14 linear rounds, 3-season deals, goaltenders 6, top 4",
  CG.FORMAT_RULES.full.roster_max === 17 && CG.FORMAT_RULES.full.quota.G === 2 && CG.FORMAT_RULES.full.salary_cap === 40000000 && CG.FORMAT_RULES.full.weeks === 8 &&
  CG.FORMAT_RULES.full.trade_deadline_week === 6 && CG.FORMAT_RULES.full.draft_rounds === 14 && !CG.FORMAT_RULES.full.draft_snake && CG.FORMAT_RULES.full.max_contract_years === 3 &&
  CG.FORMAT_RULES.full.cap_goalie === 6 && CG.FORMAT_RULES.full.playoff_per_div === 4 && CG.FORMAT_RULES.full.series_cap === null && CG.FORMAT_RULES.full.playoff_min_gp === 0);
A("full: the roster shape adds up to roster_max", (function(){ const r = CG.FORMAT_RULES.full; return r.quota.F + r.quota.D + r.quota.G === r.roster_max; })());
A("basic: the group caps (7 F, 5 D, 3 G) add up to the fifteen (v3.64, Q29)", (function(){ const r = CG.FORMAT_RULES.basic; return r.quota.F + r.quota.D + r.quota.G === r.roster_max; })());
A("basic goaltending covers a nine-game week with room (3 G x 6 games)", CG.FORMAT_RULES.basic.quota.G * CG.FORMAT_RULES.basic.cap_goalie >= 9);
A("the series cap and the floor read through the helpers", CG.seriesCap({ pos:"G", season:{ format:"basic" } }) === 4 && CG.seriesCap({ squad:"tc", season:{ format:"basic" } }) === 4 && CG.seriesCap({ pos:"G", season:{ format:"full" } }) === 6 && CG.seriesCap({ pos:"C", season:{ format:"full" } }) === 3 && CG.playoffMinGp({ format:"basic" }) === 12 && CG.playoffMinGp({ format:"full" }) === 0);   /* v4.52: six; v5.34: twelve */
/* v2.67: the floor is the season's to publish. A season row overrides the format, 0 is honored as "no floor", and
   an unset row falls through to the format's figure, mirroring public.season_rules(). */
A("the season's published floor overrides the format, 0 included, null falls through", CG.playoffMinGp({ format:"basic", playoff_min_gp:16 }) === 16 && CG.playoffMinGp({ format:"basic", playoff_min_gp:20 }) === 20 && CG.playoffMinGp({ format:"basic", playoff_min_gp:0 }) === 0 && CG.playoffMinGp({ format:"basic", playoff_min_gp:null }) === 12 && CG.fmt("draft_rounds", { format:"basic", draft_rounds:12 }) === 12);
/* v4.01 (commissioner): the floor is 30% of the season's length, worked out by the database; the editor shows it, never writes it */
A("the Control Center season editor shows the floor read-only and does not send it", /<input id="ssPoMin" type="number" value="'\+CG\.fmt\("playoff_min_gp", s\)\+'" readonly/.test(live) && !/poRaw/.test(live) && !/playoff_min_gp:\(/.test(live));
A("the database overlays it the same way", /jsonb_strip_nulls\(jsonb_build_object\('draft_rounds', s\.draft_rounds, 'playoff_min_gp', s\.playoff_min_gp\)\)/.test(R("sql/2026-09-19-playoff-floor-setting.sql")));
A("the composition in words", CG.rosterShapeWords({ format:"basic" }) === "7 F / 5 D / 3 G" && CG.rosterShapeWords({ format:"full" }) === "9 F / 6 D / 2 G");

console.log("\n— the helpers");
A("anything but 'full' is basic", CG.seasonFormat({}) === "basic" && CG.seasonFormat({ format: "basic" }) === "basic" && CG.seasonFormat({ format: "full" }) === "full" && CG.seasonFormat(null) === "basic");
A("CG.fmt reads the season passed in", CG.fmt("roster_max", { format: "full" }) === 17 && CG.fmt("roster_max", { format: "basic" }) === 15);
A("weeklyCap: basic 6/6/3", CG.weeklyCap({ pos: "G", season: { format: "basic" } }) === 6 && CG.weeklyCap({ pos: "C", season: { format: "basic" } }) === 6 && CG.weeklyCap({ squad: "tc", season: { format: "basic" } }) === 3);
A("weeklyCap: full 3 skater / 6 goalie / 3 camp / uncapped pre-season", CG.weeklyCap({ pos: "G", season: { format: "full" } }) === 6 && CG.weeklyCap({ pos: "C", season: { format: "full" } }) === 3 && CG.weeklyCap({ squad: "tc", pos: "G", season: { format: "full" } }) === 3 && CG.weeklyCap({ pos: "G", stage: "preseason", season: { format: "full" } }) === Infinity);
A("...and the basic pre-season is not a thing (no exemption)", CG.weeklyCap({ pos: "G", stage: "preseason", season: { format: "basic" } }) === 6);
/* v2.73: depth is carried in camp and, called up, counts like anyone else; only pre-season loans sit outside the shape by origin */
A("spots outside the shape: pre-season loans only, never management, never depth", !CG.spotOutsideShape({ origin: "depth_random" }) && CG.spotOutsideShape({ origin: "preseason_random" }) && CG.spotOutsideShape({ origin: "latecomer_random" }) && !CG.spotOutsideShape({ origin: "assigned" }) && !CG.spotOutsideShape({ origin: "preseason_random", mgmt: "gm" }));
A("the default quota before a season loads is the standard's", CG.ROSTER_QUOTA.G === 3 && CG.ROSTER_QUOTA.F === 7 && CG.CAMP_MAX === 10);

console.log("\n— every reader goes through the format (no stray literals)");
A("the season load derives cap / roster / quota / camp from the format", /CG\.CAP = \(season && season\.salary_cap\) \? season\.salary_cap : CG\.fmt\("salary_cap", season\);/.test(live) && /CG\.ROSTER_QUOTA = Object\.assign\(\{\}, CG\.fmt\("quota", season\)\);/.test(live) && /CG\.CAMP_MAX = CG\.fmt\("camp_max", season\);/.test(live));
A("no `|| 17` roster fallback survives in the live client", !/\|\|\s*17\b/.test(live + hub + pub + pub2));
A("no `? 6 : 3` goalie cap survives", !/\? 6 : 3/.test(live + hub + pub + pub2));
A("the Squad Room reads the quota and camp size", /cap = CG\.ROSTER_QUOTA\[grp\]/.test(hub) && /< CG\.CAMP_MAX;/.test(hub) && !/CG\.SQUAD_CAPS/.test(hub));
A("the Squads meter caps camp at CG.CAMP_MAX and goaltenders at the quota", /meter\("training camp",tcSq\.length,CG\.CAMP_MAX>=999\?null:CG\.CAMP_MAX\)/.test(hub) && /meter\("goaltenders",grpN\("G"\),qG\)/.test(hub) && /meter\("active roster",proSq\.length,CG\.ROSTER_MAX\)/.test(hub));
/* v3.54: the line creator no longer refuses a goalie line; its yellow/red outline reads the weekly cap
   through CG.weekLoad (gameCapFor -> weeklyCap), so it follows the format the same way */
A("the line creator's goalie rule follows the weekly cap", /CG\.lineCapState = function/.test(hub) && /if \(!load \|\| !isFinite\(load\.cap\)\) return null;/.test(hub));
A("the playoff series flag follows the series cap (v4.47; the weekly cap of 6 hid a fifth game)", /CG\.seriesCap\(\{ pos: isGoalie \? "G" : "C" \}\)/.test(pub2));
A("playoffs: per-division and series length are the format's, in every format since v3.63 (Q64)", /return CG\.fmt\("playoff_per_div"\) \|\| CG\.PLAYOFF_PER_DIV_DEFAULT;/.test(live) && /return CG\.fmt\("playoff_best_of"\) \|\| 7;/.test(live));
A("Road to N is empty without a pre-season; eligibility is the cutoff alone in basic", /if \(!CG\.fmt\("preseason"\)\) return out;/.test(live) && /if \(CG\.isBasic\(_sR\)\) return true;/.test(live));
A("rights classes only exist in full", /if \(CG\.fmt\("rights"\) && served > 0/.test(live));
A("trades: picks are not assets in basic", /if \(!CG\.fmt\("pick_trades"\)\) return \[\];/.test(live) && /Draft picks are not traded in the basic format — trade players only \(Rule 2\.3\)/.test(live));
A("term selects follow the format", (live.match(/\[1,2,3\]\.slice\(0, CG\.fmt\("max_contract_years"\)\)/g) || []).length === 4 && /\[1,2,3\]\.slice\(0, CG\.fmt\("max_contract_years"\)\)/.test(hub));
/* v2.64: the round count is the commissioner's to publish per season; the format's figure is the default the field offers */
A("the draft board is built to the rounds the commissioner enters (format figure as the default), snake copy gated", /var rounds = parseInt\(\(document\.getElementById\("dRounds"\)\|\|\{\}\)\.value, 10\);/.test(live) && /if \(key === "draft_rounds"\)\{ var sn = s \|\| CG\.SEASON; if \(sn && sn\.draft_rounds\) return sn\.draft_rounds; \}/.test(live) && /\["as_drawn","Keep the drawn order"/.test(live) && /CG\.fmt\("draft_snake"\)\?CG\.fmt\("draft_rounds"\)\+' rounds in a snake/.test(live));
A("Rule 2.9 in basic is the sign-up cutoff", /if \(CG\.isBasic\(\)\)\{\s*var s0 = CG\.SEASON \|\| \{\}, dl0 = s0\.signup_deadline_at \|\| s0\.registration_deadline;/.test(live));

console.log("\n— the Seasons editor");
A("a Format select, first in the form", /<select id="ssFormat">/.test(live) && /CG\.FORMAT_NAME\[f\]/.test(live));
A("new seasons default to the standard", /format:"basic",\s*salary_cap:CG\.FORMAT_RULES\.basic\.salary_cap, roster_max:CG\.FORMAT_RULES\.basic\.roster_max,/.test(live));
/* v4.52 (commissioner, 2026-11-17: "Keep the roster size at 12 for the full season"): the roster limit is the season's own,
   typed from 9 to the format's most; it was the format's alone and the save wrote it back over any other. Pinned: the field's
   range, the save refusing anything outside it, a season keeping its own figure in its own format, and the reader */
A("roster_max is the season's, 11 (v6.09) to the format's most", /roster_max:rosterMax,/.test(live) && !/roster_max:fr\.roster_max,/.test(live) &&
  /id="ssRoster" type="number" min="11" max="'\+CG\.FORMAT_RULES\[s\.format==="full"\?"full":"basic"\]\.roster_max\+'" value="'\+\(s\.roster_max\|\|CG\.fmt\("roster_max", s\)\)\+'"/.test(live) &&
  /if \(!\(rosterMax >= 11 && rosterMax <= fr\.roster_max\)\)\{ CG\.toast\(/.test(live) &&
  /rEl\.value = \(!isNew && f === \(s\.format === "full" \? "full" : "basic"\) && s\.roster_max\) \? s\.roster_max : r\.roster_max;/.test(live) &&
  CG.fmt("roster_max", { format:"basic", roster_max:12 }) === 12 && CG.fmt("roster_max", { format:"basic" }) === 15);
/* v4.24: the basic cutoff is the day before the draft (commissioner, 2026-10-20), no longer the Thursday strictly before */
A("Auto-space has a basic path spaced from draft night", /if \(fmtSel\.value === "basic"\)\{/.test(live) && /var cutoffDay = CG\.dayAdd\(draftDay, -1\);/.test(live) && /the Wednesday strictly after/.test(live));
A("a basic season refuses pre-season / free-agency dates on save", /A basic-format season has no pre-season or free-agency window/.test(live));
A("the format travels with the save", /status:document\.getElementById\("ssStatus"\)\.value, format:fmtV,/.test(live));

console.log("\n— the rulebook: basic binding, full shelved");
const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
const find = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return s; throw new Error("no " + id); };
const sec = (id) => find(id).paragraphs.join(" "), secFull = (id) => (find(id).full || find(id).paragraphs).join(" ");
const shelved = ["0.2","0.3","0.4","0.5","0.6","0.7","0.8","0.9","1.1","2.1","2.2","2.3","2.4","2.5","2.6","2.8","2.9","3.1","5.2","8.1","8.3"];
A("every format-dependent section carries a full variant", shelved.every((id) => Array.isArray(find(id).full) && find(id).full.length > 0), shelved.filter((id) => !find(id).full).join(","));
A("...and no other section does", rb.chapters.every((c) => c.sections.every((s) => shelved.includes(s.id) || !s.full)));
A("0.1 explains the two formats and Appendix A", /basic format is the league standard/.test(sec("0.1")) && /full format/.test(sec("0.1")) && /Appendix A/.test(sec("0.1")));
/* v3.26 re-pinned: 2.1 used to LEAD with the quota form ("its composition by position group — the
   number of forwards, defensemen and goaltenders") and offer lines-plus-flex as an option. That is
   the full format's shape. Under basic the composition IS lines plus flex and the group maxima are
   derived from it (2 lines + 3 flex = 15, giving F9 / D7 / G5 in format_rules). The re-pin checks
   the in-force shape is the one stated, not merely that the sentence exists. */
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the published maxima, the Season 1 composition of seven, five and three and the depth carried in camp gave way to published minimums and the Season 2 roster of fifteen (15) with no club training camps */
A("2.1: season-settings roster shape, management inside, published minimums, the Season 2 roster, no depth in camp", /determine, for each season, the size and composition of the active roster/.test(sec("2.1"))
  && /The composition is published as the minimum number of forwards, defensemen and goaltenders a club must carry on its active roster, together with the total it may not exceed/.test(sec("2.1")) && !/The composition is published as the greatest number of forwards, defensemen and goaltenders a club may carry/.test(sec("2.1"))
  && /For Season 2 the commissioner has set the roster at fifteen \(15\) players for the whole season, with minimums of six \(6\) forwards, four \(4\) defensemen and one \(1\) goaltender, no maximum in any position group and no club training camps/.test(sec("2.1")) && !/seven \(7\) forwards, five \(5\) defensemen and three \(3\) goaltenders, fifteen \(15\) in all/.test(sec("2.1"))
  && !/composition by position group/.test(sec("2.1")) && /shall publish them to the clubs before that season's draft/.test(sec("2.1")) && /counted within the published composition in their own position groups/.test(sec("2.1")) && !/training camp as depth/.test(sec("2.1")) && !/Camp is not counted against the published composition/.test(sec("2.1")));
A("2.1 (shelved): seventeen, two goaltenders, loans", /seventeen \(17\) players/.test(secFull("2.1")) && /two \(2\) goaltenders/.test(secFull("2.1")) && /Pre-season loans are the one exception/.test(secFull("2.1")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the depth placement in a camp drawn at random gave way to the training camp pool for every player neither selected nor placed for an unused selection */
A("2.8: rounds a season setting, snake, random every season, cutoff is the whole test, no pick trading, the unplaced join the training camp pool", /commissioner shall determine the number of rounds for each season's draft/.test(sec("2.8")) && /bears no relation to the previous season/.test(sec("2.8")) && /registration by the cutoff is the sole test/.test(sec("2.8")) && /Draft picks are not club assets under the basic format/.test(sec("2.8")) && /Every registered player who is neither selected nor placed for a selection a club never used joins the training camp pool \(Rule S2\.5\)\./.test(sec("2.8")) && !/as depth in the training camp of a club drawn at random/.test(sec("2.8")));
/* the pay scale is now a formula, not fifteen fixed figures — the round count itself is a season setting */
A("...the draft pay scale is a formula on the $750K floor and $250K increment, published with the round count", /round N pays \$750,000 and round one pays \$750,000 plus \$250,000 multiplied by \(N − 1\)/.test(sec("2.8")) && /league minimum salary is \$750,000/.test(sec("2.5")) && /multiple of \$250,000 above it/.test(sec("2.5")) && /published with the round count/.test(sec("2.8")));
A("...every selection in a round carries an identical cap hit", /Every selection in a round carries an identical cap hit/.test(sec("2.8")));
A("2.8 (shelved) keeps fourteen rounds, the lottery and pick trading, with the five-game slip corrected", /fourteen \(14\) rounds/.test(secFull("2.8")) && /NHL-style draft lottery/.test(secFull("2.8")) && /Draft picks are club assets/.test(secFull("2.8")) && !/five-game/.test(secFull("2.8")) && /three-game/.test(secFull("2.8")));
A("0.6 (shelved) also corrected", !/five-game/.test(secFull("0.6")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the signing of waived players from the draft's conclusion gave way to "The basic format has no free agency and no signings", a player leaving through waivers or a removal */
A("2.2: no market, no free agency and no signings (a player leaves through waivers), no rights classes", /no free-agency period: no window in the calendar during which contracts are negotiated, and no open market in which a club bids/.test(sec("2.2")) && /The basic format has no free agency and no signings: a player leaves a club's roster through waivers or the league office's removal \(Rule S2\.4\)/.test(sec("2.2")) && !/From the conclusion of the draft until the movement deadline/.test(sec("2.2")) && /The basic format recognizes no classes of player rights/.test(sec("2.2")));
A("2.3: players only", /Draft picks are not tradeable assets in the basic format/.test(sec("2.3")));
/* v5.25 (commissioner, 2026-12-10: "After the current season's move deadline, signups and owner applications for the next season should open") */
A("2.4: midnight after the Friday of the fourth game week; registration and owner applications for the next season open", /Friday of the fourth \(4th\) game-week/.test(sec("2.4")) && /Registration and owner applications for the following season open when the deadline passes/.test(sec("2.4")));
A("2.5: one-season deals, no extensions, no held rights, the cap year is the season", /term of one \(1\) season/.test(sec("2.5")) && /no contract extension, no re-signing and no retained player rights/.test(sec("2.5")) && /The cap year is the season/.test(sec("2.5")) && /\{\{CAP\}\}/.test(sec("2.5")));
A("2.6: a manager holds a roster spot in the published composition", /holds one of the club's active-roster spots in their own position group within the published composition \(Rule 2\.1\)/.test(sec("2.6")));
/* v4.90 (commissioner, 2026-12-01: "Allow position change requests at any point up until the trade deadline."): a basic season closes position changes at the movement deadline, no longer at the sign-up cutoff */
A("2.9: the trade deadline (v4.90)", /A position-change request may be filed at any time until the movement deadline of Rule 2\.4 \(the trade deadline\)\./.test(sec("2.9")));
A("3.1 stored clause states the live shape (six weeks, 54)", /runs six \(6\) game-weeks/.test(sec("3.1")) && /for 54 games per club/.test(sec("3.1")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): six a week, the camp cap of three and "the cap of Rule 8.3 applies in its place" gave way to no weekly limit for any player and the series limits in a playoff lineup */
A("5.2: no weekly limit for rostered or pool players, the series limits govern a playoff lineup", /There is no weekly limit on the games a player, rostered or in the training camp pool, may play \(Rule S2\.7\)\./.test(sec("5.2")) && !/may play in more than six \(6\) games in a game-week/.test(sec("5.2")) && !/Training-camp players are subject to a cap of three \(3\) games in a game-week/.test(sec("5.2")) && /is within the series limits of Rules 8\.3 and S2\.7 in a playoff game/.test(sec("5.2")) && !/In the playoffs the cap of Rule 8\.3 applies in its place/.test(sec("5.2")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): "no weekly availability quota beyond the appearance cap of Rule 5.2" lost its cap clause, there being no weekly cap */
A("5.1: no availability quota", /The league sets no weekly availability quota: a player may mark themselves available for as many or as few of the week's games as they can play/.test(sec("5.1")) && !/beyond the appearance cap of Rule 5\.2/.test(sec("5.1")) && !/at least six \(6\) of the week/.test(sec("5.1")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the top three in each division, the six-club field and the first seed's bye gave way to one table, the top four (4), 1 v 4 and 2 v 3 */
A("8.1: one table, the top four, 1 v 4 and 2 v 3, no divisions and no bye", /The clubs are ranked in a single table\./.test(sec("8.1")) && /the top four \(4\) clubs in the table qualify for the CGHL playoffs and are seeded one through four in the order of the table/.test(sec("8.1")) && /the first seed meets the fourth and the second seed meets the third, and the two winners meet in the final/.test(sec("8.1")) && !/top three \(3\) clubs in each division/.test(sec("8.1")) && !/six-club field/.test(sec("8.1")) && !/receives a bye/.test(sec("8.1")));
/* v4.01 (commissioner): the floor is 30% of the season, not a season setting (Rules 0.1, 8.3, 10.1) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the series cap no longer names a training-camp player, and "first seed plays no series in the opening week" gave way to "No club receives a bye" */
A("8.3: best-of-seven 2-2-3, four a series for everyone, no byes", /best-of-seven series played within a single game-week in a 2-2-3 format/.test(sec("8.3")) && /No player, whether a skater or a goaltender, may play in more than four \(4\) games of a single series/.test(sec("8.3")) && !/training-camp player/.test(sec("8.3")) && /the playoff eligibility floor\) is twelve \(12\)/.test(sec("8.3")) /* v5.34 */ && !/thirty percent \(30%\) of a club/.test(sec("8.3")) && !/eighteen|\b18\b/.test(sec("8.3")) && /Rules 2\.1 and 2\.8/.test(sec("10.1")) && /The playoff eligibility floor is not a season setting/.test(sec("10.1")) && /\(Rule 2\.8\) are season settings rather than fixed provisions/.test(sec("0.1")) && /No club receives a bye, and in every series, the final included, the higher seed is the club seeded higher under Rule S2\.9\./.test(sec("8.3")) && !/first seed plays no series in the opening week/.test(sec("8.3")));
A("0.4/0.6 carry their shelved titles", find("0.4").fullTitle === "Step three: the pre-season" && find("0.6").fullTitle === "Step five: rookie placement and free agency" && find("0.4").title === "Step three: draft week");
/* v5.77 (commissioner 2026-12-17, "Delete them"): the definition of "Depth" or "depth placement" gave way to the training camp pool and the waiver order, defined by Rule S2.5 */
A("10.1 defines Season format and the training camp pool, and no longer Depth", /“Season format” means/.test(sec("10.1")) && /“Training camp pool” and “waiver order” carry the meanings given in Rule S2\.5\./.test(sec("10.1")) && !/“Depth” or “depth placement” means/.test(sec("10.1")));
A("the 2.48 changelog entry exists and the head is at least 2.48", (() => { const e = rb.changelog.find((c) => c.version === "2.48"); return !!e && /Saturday September 19/.test(e.summary) && /puck drop Wednesday September 23/.test(e.summary) && /playoffs from November 4/.test(e.summary) && parseFloat(rb.changelog[0].version) >= 2.48; })());
A("American spelling throughout the basic text", !/practis|colour|centre|organis|defence|favour/i.test(shelved.map(sec).join(" ") + sec("0.1") + sec("10.1")));

console.log("\n— the renderer: pure, and the appendix carries the other format");
const rctx = { console, Object, Array, JSON, String }; rctx.CG = { CONTENT: { rulebook: rb } }; vm.createContext(rctx);
vm.runInContext(pub2.match(/CG\.rulebookForFormat = function[\s\S]*?\n\};/)[0], rctx);
const before = JSON.stringify(rb);
const basicBook = rctx.CG.rulebookForFormat(rb, "basic"), fullBook = rctx.CG.rulebookForFormat(rb, "full");
A("the input rulebook is never mutated", JSON.stringify(rb) === before);
const appx = (b) => b.chapters.find((c) => c.num === "A");
A("basic: chapters 0–10 bind, Appendix A holds the full variants", basicBook.format === "basic" && appx(basicBook) && appx(basicBook).shelved && appx(basicBook).sections.length === shelved.length && /full format, held in reserve/.test(appx(basicBook).title));
A("...numbered A.<id> with the shelved text", appx(basicBook).sections.every((s) => /^A\./.test(s.id)) && appx(basicBook).sections.find((s) => s.of === "2.1").paragraphs.join(" ").includes("seventeen (17) players"));
A("...and the binding 2.1 is the basic one", basicBook.chapters[2].sections.find((s) => s.id === "2.1").paragraphs.join(" ").includes("determine, for each season, the size and composition of the active roster"));
A("full: the roles swap — 2.1 binds with seventeen, Appendix A holds the basic text", fullBook.format === "full" && fullBook.chapters[2].sections.find((s) => s.id === "2.1").paragraphs.join(" ").includes("seventeen (17) players") && appx(fullBook).sections.find((s) => s.of === "2.1").paragraphs.join(" ").includes("determine, for each season, the size and composition of the active roster") && /basic format/.test(appx(fullBook).title));
A("...with the shelved titles restored for the full book", fullBook.chapters[0].sections.find((s) => s.id === "0.4").title === "Step three: the pre-season");
A("the page head names the format and the appendix", /This season runs the basic format, the league standard; the full format is preserved in Appendix A\./.test(pub2) && /rb-shelved/.test(pub2));

console.log("\n— the public surfaces follow the format");
A("home: the timeline drops the pre-season row and says snake in basic", /CG\.fmt\("preseason"\) \? sD\.preseason_starts_at : null/.test(pub) && /CG\.fmt\("draft_snake"\) \? CG\.fmt\("draft_rounds"\)\+" rounds, snake order, live on the site"/.test(pub));
A("standings hero: the spots-per-division is read, not stated", /playoff spots per division/.test(pub) && !/Three playoff spots per division/.test(pub));
A("the live bracket names rounds from the generator's function and shows byes", /CG\.playoffRoundName\(rd\)/.test(pub) && /BYE<\/span>/.test(pub));

console.log(ok ? "\nPASS" : "\nFAIL");
process.exit(ok ? 0 : 1);
