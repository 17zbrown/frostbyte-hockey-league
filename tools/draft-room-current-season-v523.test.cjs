/* v5.23 (commissioner, 2026-12-10): "the draft room is still showing the season 1 draft. After the end of the season, the
   draft room should show the upcoming draft info." Every link to the draft room is a bare "#/draft", so from the Season 1
   archive (?season=1) it read Season 1's finished draft. The router's current-season rule (core.js seasonPageMove, which
   held only the Season page) now reads a page's own def.current, and the draft room and the Season page both set it.
   The browser checks are in tools/ui/nav.test.cjs ("v5.23: ..."). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 300) : "")); } };

console.log("# the router's rule");
const core = R("src/s2/js/core.js");
A("the rule reads the page's own def.current, never a page name", /function seasonPageMove\(r, def\) \{/.test(core) && /if \(!def \|\| !def\.current \|\| !named \|\| \(cur && view && view\.season === cur\.number\)\) return null;/.test(core) && !/r\.name !== "season"/.test(core));
A("the router hands it the page the address names, and shows the page's own sentence while it moves", /var sm = seasonPageMove\(r, S2\.pages\[r\.name\]\);/.test(core) && /opening\("Opening " \+ sm\.name, sm\.why \+ " This page moves on by itself\."\); location\.replace\(sm\.to\); return;/.test(core));
A("the move goes to the same page on the current season (no ?season=), so it cannot repeat", /return \{ to: S2\.seasonHref\(null, location\.hash\),/.test(core));
/* v5.25 (commissioner, 2026-12-10: "the pages should follow the season currently running. If it is the off season, the
   pages should show the previous season until the new owners have been set, then it should move to the upcoming season"):
   the move goes to the site season (the model's M.siteSeason, the database's site_season_number()), no longer core.js's
   own "active, else the next upcoming"; tools/site-season-v525.test.cjs pins the rule itself */
A("the page moves to the site season, the model's one reading", /cur = siteSeason\(\), view = S2\.M && S2\.M\.view;/.test(core) && /function siteSeason\(\) \{ var m = S2\.M; return m \? rowFor\(m\.siteSeason\) : null; \}/.test(core));

console.log("\n# the pages that belong to the current season");
const pageDef = (file, name) => { const s = R(file), i = s.indexOf('S2.page("' + name + '", {'); return i < 0 ? "" : s.slice(i, i + 700); };
const dr = pageDef("src/s2/js/pages/draft.js", "draft"), se = pageDef("src/s2/js/pages/league.js", "season");
A("the draft room is the current season's", /current: "The draft room shows the current season's draft\.",/.test(dr));
A("the Season page still is", /current: "The season page is the current season's\.",/.test(se));
const others = fs.readdirSync(path.join(ROOT, "src/s2/js/pages")).filter((f) => /\.js$/.test(f)).map((f) => R("src/s2/js/pages/" + f)).join("\n");
A("no other page opted in by accident (archives keep their standings, games and players)", (others.match(/^\s*current: "/gm) || []).length === 2);

console.log("\n# the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.23"), ej = JSON.stringify(e || {});
A("5.23 has an entry for the draft room and the upcoming draft", !!e && /draft room/i.test(ej) && /next season's draft/.test(ej), ej);
A("...in the house register", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
