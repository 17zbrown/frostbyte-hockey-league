/* v6.00 (2026-12-22): the commissioner, on Today's race table: widen it to the Power rankings' edges and use the room for
   "power play % and penalty kill %, plus other detailed numbers that show what makes each club good, bad or unusual"; the
   column list was approved with "Build it". The table runs the full width (one column, not Season 1's two), adds GF/GP,
   GA/GP, DIFF, PP%, PK%, SOG/GP, SA/GP, S%, SV% and FO%, and scrolls sideways under a pinned place and club where it does
   not fit. Shots per game, shooting and save percentage join M.clubStats, the one definition Stats reads too.
   Browser checks were run by hand on real data at 1440, 1024, 768 and 375 px (the session's notes). No rule changed.
   Run: node tools/race-table-v600.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 300))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); return i < 0 || j < 0 ? "" : s.slice(i, j); };

const md = R("src/s2/js/model.js"), td = R("src/s2/js/pages/today.js"), lg = R("src/s2/js/pages/league.js"), css = R("src/s2/css/today.css");

console.log("# the model: shots per game, shooting and save percentage in M.clubStats");
const clubSrc = between(md, "  const CLUB_STATS = {", "  M.clubRank = ");
A("the club block is found", clubSrc.length > 500 && /M\.clubDisplay = /.test(clubSrc));
A("a club's goals add up its box-score lines (CLUB_SUM g), against goals are the opposing club's", /const CLUB_SUM = \["g", "sog",/.test(clubSrc) && /a\.ga \+= o \? num\(o\.g\) : 0;/.test(clubSrc));
A("shooting is goals on the club's shots, saves the opposing goals on its shots, none without a shot",
  /a\.sh_pct = div\(a\.g, a\.sog\); a\.sv_pct = a\.sa \? 1 - a\.ga \/ a\.sa : null;/.test(clubSrc));
A("the four join CLUB_STATS with their own shown forms", /sog_pg: \{ label: "Shots" \}, sa_pg: \{ label: "Shots against", better: "low" \}/.test(clubSrc) &&
  /sh_pct: \{ label: "Shooting", show: \(v\) => \(v \* 100\)\.toFixed\(1\) \+ "%"/.test(clubSrc) && /sv_pct: \{ label: "Saves", show: \(v\) => v\.toFixed\(3\)\.replace\(\/\^0\/, ""\)/.test(clubSrc));

/* the real block, run on a small league: two box-score games, a forfeit with no box score and a playoff game left out */
const tot = (g, sog) => ({ g: g, sog: sog, hits: 1, blk: 0, tk: 0, gv: 0, int: 0, pim: 2, fow: 5, fot: 10 });
const GAMES = [
  { id: 1, home: "AAA", away: "BBB", isFinal: true, hasBox: true, stage: "regular", t: { AAA: tot(4, 20), BBB: tot(1, 10) } },
  { id: 2, home: "BBB", away: "AAA", isFinal: true, hasBox: true, stage: "regular", t: { BBB: tot(2, 15), AAA: tot(3, 25) } },
  { id: 3, home: "AAA", away: "BBB", isFinal: true, hasBox: false, stage: "regular", t: {} },
  { id: 4, home: "AAA", away: "BBB", isFinal: true, hasBox: true, stage: "playoffs", t: { AAA: tot(9, 9), BBB: tot(9, 9) } }
];
const M = { teams: [{ code: "AAA" }, { code: "BBB" }, { code: "CCC" }], games: GAMES, game: (id) => ({ totals: GAMES.filter((g) => g.id === id)[0].t }), toi: String };
const ctx = { M: M, console: console }; vm.createContext(ctx);
vm.runInContext([
  "const num = (x) => (typeof x === \"number\" && isFinite(x) ? x : 0);",
  "const div = (a, b) => (b ? a / b : null);",
  md.split("\n").filter((l) => /^  const fmtN = /.test(l))[0],
  clubSrc
].join("\n"), ctx);
const a = M.clubStats("AAA"), b = M.clubStats("BBB"), c = M.clubStats("CCC");
A("only regular-season games with a box score count (2, not the forfeit or the playoff game)", a.bx === 2 && b.bx === 2, [a.bx, b.bx]);
A("shots per game: 45 on 2 games is 22.5 for, 25 is 12.5 against", a.sog_pg === 22.5 && a.sa_pg === 12.5, [a.sog_pg, a.sa_pg]);
A("shooting 7 goals on 45 shots shows 15.6%", M.clubDisplay("sh_pct", a.sh_pct) === "15.6%", M.clubDisplay("sh_pct", a.sh_pct));
A("saves: 3 goals on 25 shots against shows .880; the other side 7 on 45 shows .844",
  M.clubDisplay("sv_pct", a.sv_pct) === ".880" && M.clubDisplay("sv_pct", b.sv_pct) === ".844", [a.sv_pct, b.sv_pct]);
A("a club with no box score has no figure (a dash), never 0 or NaN", c.sh_pct === null && c.sv_pct === null && c.sog_pg === null && M.clubDisplay("sv_pct", c.sv_pct) === "\u2013");

console.log("\n# Today's race table");
const cells = between(td, "  function signedN(v)", "  function raceTable(d)");
A("the column list is the approved one, in order", JSON.stringify((cells.match(/\[[01], "[^"]+"/g) || []).map((x) => x.replace(/^\[[01], "|"$/g, ""))) ===
  JSON.stringify(["GF/GP", "GA/GP", "DIFF", "PP%", "PK%", "SOG/GP", "SA/GP", "S%", "SV%", "FO%"]), cells.match(/\[[01], "[^"]+"/g));
A("groups open at goals, special teams, shots and faceoffs", (cells.match(/\[1, "/g) || []).length === 4);
const tctx = { M: M }; vm.createContext(tctx);
vm.runInContext(cells + "\nthis.COLS = RACE_COLS;", tctx);
const row = { gf: 55, ga: 19, gp: 9, diff: 36, pp_pct: 47.1, pk_pct: 77.8 };
const got = tctx.COLS.map((col) => col[3](row, a).replace(/<[^>]+>/g, ""));
A("a row prints goals per game to two places, a signed difference, special teams to one place, then the club's own figures",
  JSON.stringify(got) === JSON.stringify(["6.11", "2.11", "+36", "47.1%", "77.8%", "22.5", "12.5", "15.6%", ".880", "50.0%"]), got);
const none = tctx.COLS.map((col) => col[3]({ gf: 0, ga: 0, gp: 0, diff: 0, pp_pct: null, pk_pct: null }, c).replace(/<[^>]+>/g, ""));
A("a club with no games reads dashes and a level 0, never NaN", none.every((x) => x === "\u2013" || x === "0") && !/NaN/.test(none.join("")), none);
A("a negative difference wears the true minus and the loss ink", tctx.COLS[2][3]({ diff: -15 }) === '<span class="lg-neg">\u221215</span>');
const tbl = between(td, "  function raceTable(d) {", "  function raceSection() {");
A("every heading carries the abbreviation popup's title", /'><abbr title="' \+ esc\(c\[2\]\) \+ '">' \+ esc\(c\[1\]\) \+ "<\/abbr><\/th>"/.test(tbl));
A("the table is its own sideways box (core's S2.sbox), named for a screen reader", /S2\.sbox\(\{ key: "tdRace" \+ \(d\.division \|\| ""\), label: name, cls: "td-stw"/.test(tbl));
A("the club's figures come from M.clubStats, the row's from the standings", /var a = M\.clubStats\(r\.code\) \|\| \{\};/.test(tbl) && /c\[3\]\(r, a\)/.test(tbl));
A("the page binds the edges after it draws", /after: function \(root\) \{ bindRail\(root\); raceEdges\(root\);/.test(td));
A("raceEdges pins only while the table scrolls, and lets go of a box that left the page",
  /box\.classList\.toggle\("td-scroll", over\);/.test(tbl) && /if \(!box\.isConnected\) \{ if \(ro\) ro\.disconnect\(\); return; \}/.test(tbl));
A("the legend says what each number counts", td.includes("<span>Goals and special teams count every final. Shots, saves and faceoffs count the games with a box score</span>"));

console.log("\n# the look");
A("one column: the two-up grid for Season 1's divisions is gone", /\.td-race-divs \{ display: grid; gap: 40px; \}/.test(css) && !/\.td-race-divs \{ grid-template-columns/.test(css));
A("the box is never capped in height", /\.td-stw \{[^}]*--sbox-max: none;/.test(css));
A("no column is hidden on a narrow screen any more (a scroll keeps every number)", !/\.td-st \.(gp|l5) \{ display: none/.test(css));
A("while it scrolls the place and club are pinned on an opaque canvas, the club after the 24 px place",
  /\.td-scroll \.td-st \.rk, \.td-scroll \.td-st \.cl \{ position: sticky; z-index: 1; background: var\(--canvas\); \}/.test(css) && /\.td-scroll \.td-st \.cl \{ left: 24px; \}/.test(css) &&
  /\.td-st \.rk \{[^}]*width: 24px; min-width: 24px; max-width: 24px;/.test(css));
/* v6.15: the fade is the kit's rule for every scroll box (ui.css .x-more, set by core.js S2.edges, which raceEdges calls) */
A("the right edge fades while columns sit past it, not while the box has focus", /\.sbox\.x-more:not\(:focus-visible\) \{/.test(R("src/s2/css/ui.css")) && /var over = S2\.edges\(box\);/.test(td));
A("a hovered pinned cell stays opaque under the row tint, hover gated to a fine pointer",
  /@media \(hover: hover\) and \(pointer: fine\) \{ \.td-st tbody tr:hover \{ background: var\(--fill-2\); \}\n  \.td-scroll \.td-st tbody tr:hover \.rk, \.td-scroll \.td-st tbody tr:hover \.cl \{ background: linear-gradient\(var\(--fill-2\), var\(--fill-2\)\), var\(--canvas\); \} \}/.test(css));
A("a long club name is cut, never the row", /\.td-st \.nm \{ min-width: 0; max-width: 14em; overflow: hidden; text-overflow: ellipsis; \}/.test(css));
A("borders stay with their cells (separate, no spacing) so a pinned cell keeps its rule", /\.td-st \{ width: 100%; border-collapse: separate; border-spacing: 0;/.test(css));

console.log("\n# Stats reads the same shots per game");
A("the Teams tab's SOG/GP and SA/GP read M.clubStats", /key: "sog", label: "SOG\/GP"[^\n]*r\.a\.sog_pg/.test(lg) && /key: "sa", label: "SA\/GP"[^\n]*r\.a\.sa_pg/.test(lg));

console.log("\n# the changelog");
{
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const e = CG.CONTENT.rulebook.changelog.find((x) => x.version === "6.00") || {}, ej = JSON.stringify(e);
  A("the changelog has its 6.00 entry, about the race table and special teams", typeof e.summary === "string" && Array.isArray(e.items) && e.items.length > 0 && /race/i.test(ej) && /power play/i.test(ej), ej);
  A("...with no dashes and no gendered pronouns", !DASHES.test(ej) && !/\b(he|his|him|she|her)\b/i.test(ej));
}

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
