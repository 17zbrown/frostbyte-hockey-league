/* v4.98 (2026-12-02): the commissioner's answer on FAQ rewrite audit item 1. v4.95 gave the Season 2 Game Center the Lobby
   settings box Rule 4.1 p1 incorporates by reference, with only what Chapter 4 states, and asked whether the classic
   box's "Grudge Match: Off" and "Allow Replay Skips: On" belong in it. Commissioner, 2026-12-02: "Yes, add both". Pins
   the two rows in the classic box's order, the ruling in the comment, the week guide's lobby slide, the audit mark and
   the changelog entry, found by version.
   Run: node tools/faq-gaps-site-v498.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const lobby = R("src/s2/js/lobby.js"), set = lobby.slice(lobby.indexOf("function settingsHtml(c)"), lobby.indexOf("S2.lobby = {"));

console.log("\n1. The Lobby settings box");
A("Grudge Match Off and Allow Replay Skips On, right after Mode, as the classic box ordered them",
  set.includes('["Mode", "EASHL 6v6 club game in a private lobby, on the game\'s code (Rules 4.1 and 4.2)"],\n      ["Grudge Match", "Off"],\n      ["Allow Replay Skips", "On"],\n      ["Periods",'));
A("the comment quotes the ruling and says the rows are rulebook through Rule 4.1 p1", lobby.includes('"Yes, add both"') && lobby.includes("through Rule 4.1\n     p1 they are part of the rulebook"));
A("the classic box agrees", R("src/live/part5b_public2.js").includes('["Grudge Match","Off"],') && R("src/live/part5b_public2.js").includes('["Allow Replay Skips","On"],'));
/* v6.14 (audit of 2026-12-22, rulesA-6): Rule 4.1 names the place as the site does. It read "shown in the Lobby settings
   box of each game's match card". The incorporation by reference is word for word as it was. */
A("Rule 4.1 p1 still incorporates the box by reference",
  R("src/live/part3_content.js").includes("using the lobby settings shown under Lobby settings in each game's Game Center, which form part of this rulebook by reference"));

console.log("\n2. The week guide and the audit");
/* FAQ guides follow-up (2026-12-02, after v5.00): the FAQ guides' v4.96 pass made the week guide's lobby slide a step slide beside the site's own Lobby settings
   box (it no longer prints the settings as facts tiles); the words still name both settings, which is what this pins */
A("the week guide's lobby slide names both settings", /Grudge Match off/.test(R("tools/guides/s2/week/deck.html")) && /Allow Replay Skips on/.test(R("tools/guides/s2/week/deck.html")));
const audit = R("docs/audits/2026-12-01-faq-rewrite-gaps.md"), it1 = audit.slice(audit.indexOf("\n1. "), audit.indexOf("\n2. "));
A("item 1 records the ruling and v4.98", /Closed in v4\.98/.test(it1) && it1.includes('"Yes, add both"'));

console.log("\n3. The changelog");
global.window = global; global.CG = {};
vm.runInThisContext(R("src/live/part3_content.js"));
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "4.98");
A("the changelog has a 4.98 entry naming both settings", !!e && /Grudge Match/.test(JSON.stringify(e)) && /Allow Replay Skips/.test(JSON.stringify(e)));
A("the entry keeps the house rules (no em or en dashes)", !!e && !/[–—]/.test(JSON.stringify(e)));

console.log("\n" + (n - fail) + " of " + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
