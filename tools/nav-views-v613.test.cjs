/* v6.13 (audit of 2026-12-22): a workspace page's views list is read by the header's Workspaces menu (js/core.js
   navTabs), and since v5.88 a view's third place names the hat a reader needs (S2.has). Team HQ's tab list keeps an
   icon name in that place, so every render of the header asked S2.has for five hats that do not exist and logged an
   error each time. The browser suite nav caught it ("no console or page errors"), and that suite is not in npm test,
   so this file pins the contract from the source: a view handed to the menu carries a known hat in its third place
   or nothing at all. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0;
function A(name, cond, extra) { if (cond) console.log("ok   " + name); else { fails++; console.log("FAIL " + name + (extra ? "  (" + JSON.stringify(extra) + ")" : "")); } }

const core = R("src/s2/js/core.js");
const hasBody = core.slice(core.indexOf("S2.has = function (hat) {"), core.indexOf('console.error("S2.has: no hat named "'));
const HATS = Array.from(new Set((hasBody.match(/hat === "([a-z]+)"/g) || []).map((m) => m.split('"')[1])));
A("S2.has names its hats, and says an unknown one in the console", HATS.length >= 6 && HATS.includes("awards") && hasBody.length > 0, HATS);
A("the menu still reads a view's third place as a hat", core.includes("return v.slice(1).filter(function (x) { return !x[2] || S2.has(x[2]); })"));

/* the list literal a page hands to the menu, read from its source */
function list(file, name) {
  const s = R(file), at = s.indexOf("var " + name + " = [");
  if (at < 0) return null;
  const end = s.indexOf("]];", at);
  return Function("return " + s.slice(at + ("var " + name + " = ").length, end + 2))();
}
[["src/s2/js/pages/desk.js", "PANES", "views: PANES"], ["src/s2/js/pages/control.js", "TABS", "views: TABS"]].forEach(function (p) {
  const rows = list(p[0], p[1]);
  A(p[0] + " hands the menu its " + p[1] + " list", !!rows && R(p[0]).includes(p[2]), rows && rows.length);
  const bad = (rows || []).filter((x) => x[2] && !HATS.includes(x[2]));
  A("..." + "and every third place in it is a hat S2.has knows", !!rows && bad.length === 0, bad);
});

const hq = R("src/s2/js/pages/hq.js"), tabs = list("src/s2/js/pages/hq.js", "HQ_TABS");
A("Team HQ's tab list keeps an icon in its third place (the page's own tab strip draws it)", !!tabs && tabs.every((x) => x[2] && !HATS.includes(x[2])), tabs);
A("so Team HQ hands the menu the key and the name only", hq.includes("get views() { return hqTabs().map(function (x) { return [x[0], x[1]]; }); },") && !hq.includes("get views() { return hqTabs(); }"));
/* every page that declares views is one of the three checked above: a fourth needs a row here */
const pagesDir = path.join(__dirname, "..", "src/s2/js/pages");
const withViews = fs.readdirSync(pagesDir).filter((f) => /\bviews: [A-Za-z]|get views\(\)/.test(fs.readFileSync(path.join(pagesDir, f), "utf8"))).sort();
A("the three workspace pages are the only ones that declare views", JSON.stringify(withViews) === JSON.stringify(["control.js", "desk.js", "hq.js"]), withViews);

console.log(fails ? "\n" + fails + " FAILED" : "\nPASS");
process.exit(fails ? 1 : 0);
