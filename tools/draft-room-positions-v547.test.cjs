/* v5.47: the draft room's pool filters by position (All, LW, C, RW, LD, RD, G, in rink order), no longer by group (All,
   Forwards, Defense, Goaltenders). Commissioner, 2026-12-12: "The draft room sorter shows position groups. Can you make it
   per position? but keep it clean and match the style of the site design?" It stays the house underline row (league.js
   utabs, .lg-utabs.sm, one springing underline). The tabs come from the model's own lists (M.POS, the mirror of
   CG.POS_RANK, and M.posName), each code carries its full name as a title (utabs' optional third entry, which the
   abbreviation popup reads, as the camp page's <abbr title="Left Wing">LW</abbr> does), a tab matches the position the row
   shows (the player's sign-up position, drPosName), the empty state speaks of a position, and on a phone or touch screen
   each tab is a 44 px target (the Today page's rule for its one-character week tabs). Season 2's sign-ups hold only the six
   codes (production, 2026-12-12: LW 29, C 28, LD 22, RW 20, RD 20, G 16), so the six tabs together are the whole pool.
   Browser checks: tools/ui/draftroom ("v5.47"). Run: node tools/draft-room-positions-v547.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const draft = R("src/s2/js/pages/draft.js"), league = R("src/s2/js/pages/league.js"), css = R("src/s2/css/league.css"), model = R("src/s2/js/model.js");
const dcode = strip(draft);

console.log("# the tabs");
const TABS_SRC = 'function drPosTabs() { return [["all", "All"]].concat(M.POS.map(function (p) { return [p, p, M.posName(p)]; })); }';
A("drPosTabs builds the tabs from the model's own position list and names, no second list", draft.includes(TABS_SRC));
{
  const pos = (model.match(/M\.POS = (\[[^\]]*\]);/) || [])[1], names = (model.match(/M\.POS_NAME = (\{[^}]*\});/) || [])[1];
  A("model.js still holds M.POS (rink order) and M.POS_NAME", !!pos && !!names);
  const M = { POS: vm.runInNewContext(pos), POS_NAME: vm.runInNewContext("(" + names + ")") };
  M.posName = (p) => M.POS_NAME[p] || null;
  const tabs = vm.runInNewContext(TABS_SRC + "; drPosTabs()", { M });
  A("...which reads All, then LW, C, RW, LD, RD, G, each code with its full name",
    JSON.stringify(tabs) === JSON.stringify([["all", "All"], ["LW", "LW", "Left Wing"], ["C", "C", "Center"], ["RW", "RW", "Right Wing"], ["LD", "LD", "Left Defense"], ["RD", "RD", "Right Defense"], ["G", "G", "Goaltender"]]), tabs);
}
A("the pool's row draws them in the house underline row, labeled Position", dcode.includes('utabs("drPos", drPosTabs(), DR.pos, "Position", "sm lg-dr-pos")'));
A("no group filter is left: no DR_UNITS, DR.unit, #drUnit or Position group", !/DR_UNITS|DR\.unit\b|"#drUnit"|"drUnit"|Position group/.test(dcode));
A("the choice carries across repaints (pos, All at first)", dcode.includes('q: prev.q || "", pos: prev.pos || "all",'));
A("a tap on a tab sets it and repaints the list in place", dcode.includes('var seg = S2.$("#drPos", room);') && dcode.includes("S2.segmented(seg, function (v, b) { DR.pos = v; intoRow(b); swap(list, drPoolHtml(), true);"));

console.log("\n# the filter");
A("a tab matches the player's sign-up position", dcode.includes('return drPoolLive().filter(function (p) { return (DR.pos === "all" || (DR.sign[p.id] || {}).pos === DR.pos) &&'));
A("...the same position the row shows (drPosName reads the sign-up)", dcode.includes('function drPosName(pid) { var s = DR && DR.sign && DR.sign[pid]; return (s && M.posName(s.pos)) || ""; }'));
A("the empty state speaks of a position", dcode.includes('"Nobody at this position is still available."') && !/Nobody in this group/.test(dcode));
A("the group logic the minimums need is untouched (drUnitOf)", dcode.includes('function drUnitOf(pid) { var s = DR.sign[pid], p = M.player(pid); return (s && M.UNIT[s.pos]) || (p && p.unit) || "F"; }'));

console.log("\n# the house tab helper");
{
  const src = (league.match(/function utabs\(id, items, cur, label, cls\) \{[\s\S]*?\n  \}\n/) || [])[0];
  A("league.js has utabs", !!src);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const utabs = vm.runInNewContext(src + "; utabs", { esc });
  const out = utabs("drPos", [["all", "All"], ["LW", "LW", "Left Wing"], ["X", "X", 'a"b']], "LW", "Position", "sm lg-dr-pos");
  A("an item's third entry becomes the button's title", out.includes('<button type="button" data-v="LW" title="Left Wing" aria-pressed="true">LW</button>'), out);
  A("...escaped", out.includes('title="a&quot;b"'), out);
  A("an item without one has no title, as every other row of tabs on the site", out.includes('<button type="button" data-v="all" aria-pressed="false">All</button>'), out);
  A("the row keeps its group label and classes", out.startsWith('<div class="lg-utabs sm lg-dr-pos" id="drPos" role="group" aria-label="Position">'), out);
}

console.log("\n# the look");
A("on a phone or touch screen each position tab is a 44 px target (the Today page's rule)",
  css.includes("@media (max-width: 599px), (pointer: coarse) { .lg-utabs.lg-dr-pos { gap: 4px; } .lg-dr-pos button { min-width: 44px; text-align: center; } }"));
A("the commissioner's words are kept with the change", draft.includes('"The draft room sorter shows position groups. Can you make it per\n     position? but keep it clean and match the style of the site design?"'));
{
  const mine = [draft, league, css].join("\n").split("\n").filter((l) => /v5\.47/.test(l));
  A("the v5.47 comments use no em or en dashes", mine.length >= 4 && !mine.some((l) => DASHES.test(l) || / - /.test(l)), mine.length);
}

console.log("\n# the changelog");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const e = ctx.CG.CONTENT.rulebook.changelog.filter((x) => x.version === "5.47")[0];
  A("a 5.47 entry dated 2026-12-12", !!e && e.dateIso === "2026-12-12", e && { v: e.version, d: e.dateIso });
  const words = e ? e.summary + " " + e.items.join(" ") : "";
  A("...that says the draft room's pool now filters by position, and that no rule changed", /draft room/i.test(words) && /position/i.test(words) && /no rule changes/i.test(words));
  A("...with no em or en dashes", !DASHES.test(words));
}

console.log("\n" + (n - fail) + "/" + n + " passed");
process.exit(fail ? 1 : 0);
