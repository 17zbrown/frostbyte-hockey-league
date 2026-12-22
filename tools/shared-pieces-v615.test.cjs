/* v6.15 (2026-12-22): the shared pieces part of the full audit. The commissioner: "Make sure nothing on the site looks
   bolted on or doesnt seem integrated well, and fix it. Items like extra menus added or ways different items are used
   can be checked first."
   One house pattern per concept. This file pins each thing that package made one, by its audit finding:
   - components-1   a wait inside a page is the boot wheel (S2.wheel, S2.loading, S2.empty "wait"), never bare text;
   - components-2   an empty block is S2.empty, and an empty list is the one line .no-rows;
   - components-3   a failed read says what did not load, in the site's words;
   - components-4   one sort arrow (S2.sortIcon);
   - components-6   the action first and Cancel after it;
   - components-7   one breadcrumb (S2.crumbs, the navigation package's);
   - components-9   one busy button (S2.busyBtn, .btn[aria-busy]);
   - components-10  one tinted notice box (.callout);
   - components-12  one hint that a wide table scrolls (S2.edges, .x-more);
   - components-13  a drop-in table's first cell is the row's header;
   - components-15  one row of buttons under a form (.acts);
   - components-17  one sentence case group heading (.label-h);
   - components-18  one section head (S2.secHead, with its copy alone for a repaint);
   - components-19  one page that is only a state (S2.pageState);
   - components-20  one search box (.search) and one plain field label;
   - components-24  one flat staff panel (.flat);
   - components-25  one arrow link (S2.arrow);
   - motion-8       the power ranking bars inside the entrance budget.
   Where it can, it runs the kit's own source text (the same code the browser runs) on small stand-ins. What needs a
   browser is in the tools/ui suites of the pages touched.
   Run: node tools/shared-pieces-v615.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const J = (f) => R("src/s2/js/" + f + ".js"), C = (f) => R("src/s2/css/" + f + ".css");
const JS_DIR = path.join(ROOT, "src/s2/js"), CSS_DIR = path.join(ROOT, "src/s2/css");
const jsFiles = fs.readdirSync(JS_DIR).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3))
  .concat(fs.readdirSync(path.join(JS_DIR, "pages")).filter((f) => f.endsWith(".js")).map((f) => "pages/" + f.slice(0, -3)));
const cssFiles = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4));
const SRC = {}, CSS = {};
jsFiles.forEach((f) => { SRC[f] = J(f); });
cssFiles.forEach((f) => { CSS[f] = C(f); });
/* comments record what a rule replaced, old names included, so a scan for a retired name reads the code only */
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const allJs = jsFiles.map((f) => bare(SRC[f])).join("\n"), pageCss = cssFiles.filter((f) => f !== "ui").map((f) => bare(CSS[f])).join("\n");
const ui = CSS.ui, uiBare = bare(ui), core = SRC.core, load = SRC.load;
const count = (s, t) => s.split(t).length - 1;
/* which files still hold a piece of text (code only) */
const holders = (t, files) => (files || jsFiles).filter((f) => (typeof t === "string" ? bare(SRC[f]).includes(t) : t.test(bare(SRC[f]))));
/* a statement's own text, from its first line to the first line that closes it at the same indent, or its one line */
const block = (src, start) => {
  const i = src.indexOf(start); if (i < 0) return "";
  const eol = src.indexOf("\n", i), one = src.slice(i, eol);
  if (/[;}]\s*(\/\*.*\*\/)?\s*$/.test(one) && !/\{\s*$/.test(one)) return one;
  const ind = /^ */.exec(src.slice(src.lastIndexOf("\n", i) + 1))[0], j = src.indexOf("\n" + ind + "}", i);
  return j < 0 ? "" : src.slice(i, src.indexOf("\n", j + 1));
};
/* one CSS rule's declarations, by its exact selector text */
const rule = (css, sel) => { const i = css.indexOf("\n" + sel + " {"); return i < 0 ? "" : css.slice(i + 1, css.indexOf("}", i) + 1); };

/* ---------- the kit's helpers, run from the repository's own text ---------- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const S2 = { esc, ic: (name) => "<svg data-ic=\"" + name + "\"></svg>" };
const kitText = [
  block(load, "  var WHEEL = (function () {"), block(load, "  S2.wheel = function"), block(load, "  S2.loading = function"),
  block(core, "  function emptyAct(a) {"), block(core, "  S2.empty = function"), block(core, "  S2.busyBtn = function"), block(core, "  S2.sortIcon = function"),
  block(core, "  function secCopy(o) {"), block(core, "  S2.secHead = function"), block(core, "  S2.secHead.copy = secCopy;"), block(core, "  S2.arrow = function"),
  block(core, "  S2.pageState = function"), block(core, "  S2.edges = function")];
A("every kit helper this file runs is found in core.js and load.js", kitText.every(Boolean), kitText.map((t) => t.length));
new Function("S2", "esc", kitText.join("\n"))(S2, esc);

/* ---------- components-1: one loading wheel ---------- */
const wheel = S2.wheel(), small = S2.wheel(true);
A("1: the wheel is the boot screen's eight spokes, and the small one is the same wheel with one more class",
  count(wheel, "<i style=") === 8 && wheel.includes('class="spin-w"') && small === wheel.replace('class="spin-w"', 'class="spin-w sm"') && wheel.includes('aria-hidden="true"'), wheel.slice(0, 80));
const ld = S2.loading("Loading <the> week", "dk-pad");
A("1: S2.loading is a status with the small wheel and its escaped words, and takes the host's own class",
  ld === '<p class="loading dk-pad" role="status">' + small + "<span>Loading &lt;the&gt; week</span></p>", ld.slice(0, 120));
let threw = false; try { S2.loading(""); } catch (e) { threw = /needs a label/.test(e.message); }
A("1: a wait with no words is an error, never a silent wheel", threw);
const wait = S2.empty("wait", "Loading the news");
A("1: S2.empty's wait kind draws the wheel where the icon goes and is a status",
  wait.includes('class="empty-state wait" role="status"') && wait.includes('<span class="empty-ic">' + small + "</span>") && !wait.includes("data-ic"), wait.slice(0, 140));
A("1: an error box is still an alert with its icon, and a plain empty box is neither",
  S2.empty("err", "x").includes('role="alert"') && S2.empty("err", "x").includes('data-ic="alert"') && !/role=/.test(S2.empty("none", "x")) && S2.empty("none", "x").includes('data-ic="eye"'));
A("1: the small wheel, the loading line and the wait box are styled once, in ui.css",
  /\.spin-w\.sm \{[^}]*width: 20px/.test(uiBare) && count(uiBare, "\n.loading {") === 1 && /\.loading \{[^}]*animation: spin-in/.test(uiBare) && uiBare.includes(".empty-state.wait .empty-ic { background: none; }")
  && !pageCss.includes(".loading {") && !pageCss.includes(".spin-w"));
A("1: Reduce Motion shortens the loading line's entrance as it does the boot wheel's", /\.spin, \.loading \{ animation-duration: var\(--t-ui\) !important; \}/.test(uiBare));
/* a wait drawn as words alone: a text node that starts "Loading" straight after a tag, outside the kit's helpers */
const textLoads = jsFiles.filter((f) => f !== "load" && />Loading[^<'"]*(…|\.\.\.)?<\/(p|div|span|li|td)>/.test(bare(SRC[f])));
A("1: no page writes a bare Loading line of its own", textLoads.length === 0, textLoads);
A("1: no wait drawn through the kit (S2.loading, S2.empty wait) ends in an ellipsis or a period", !/S2\.loading\("[^"]*(…|\.)"/.test(allJs) && !/S2\.empty\("wait", "[^"]*(…|\.)"/.test(allJs));
const waitSites = { flows: 1, inbox: 1, "pages/office": 1, "pages/bidding": 1, "pages/draft": 1, "pages/today": 1, "pages/desk": 7, "pages/deskav": 1, "pages/deskawards": 1,
  "pages/gamedesk": 2, "pages/pickups": 3, "pages/league": 1, "pages/lineups": 1, "pages/hq": 2, "pages/you": 2, "pages/control": 2 };
const short = Object.keys(waitSites).filter((f) => count(bare(SRC[f]), "S2.loading(") + count(bare(SRC[f]), 'S2.empty("wait"') + count(bare(SRC[f]), 'stateBox("wait"') < waitSites[f]);
A("1: every page that waits on a read uses the kit's wait", short.length === 0, short);
A("1: every wait drawn through the kit starts with the same verb", !/S2\.loading\("(?!Loading )/.test(allJs) && !/S2\.empty\("wait", "(?!Loading )/.test(allJs));

/* ---------- components-2: one empty state ---------- */
const gone = [".bd-empty", ".lg-empty", ".pf-empty", ".lg-none-p", ".pfc-none"].filter((c) => pageCss.includes(c + " ") || pageCss.includes(c + ",") || pageCss.includes(c + "-") || allJs.includes(c.slice(1) + '"') || allJs.includes(c.slice(1) + " "));
A("2: the five page-built empty states are gone, from the pages and from their stylesheets", gone.length === 0, gone);
A("2: an empty list's one line is .no-rows, styled once", count(uiBare, "\n.no-rows {") === 1 && !pageCss.includes(".no-rows {") && count(allJs, 'class="no-rows') >= 6, count(allJs, 'class="no-rows'));
A("2: the bid room's and the draft room's empty blocks are the kit's", count(bare(SRC["pages/bidding"]), 'S2.empty("none"') >= 4 && count(bare(SRC["pages/draft"]), 'S2.empty("none"') >= 2);
A("2: a profile's empty block is the kit's, with its sentence escaped as before", bare(SRC["pages/profile"]).includes('S2.empty("none", title, esc(body), extra)'));
A("2: an empty chart is a figure with the one line, so a chart's slot keeps its place", bare(SRC.charts).includes('<figure class="chart c-empty"><p class="no-rows">') && uiBare.includes(".chart.c-empty { margin: 0; }"));

/* ---------- components-3: a failed read in the site's words ---------- */
const failFiles = ["pages/desk", "pages/deskav", "pages/deskawards", "pages/gamedesk", "pages/pickups"];
const couldnt = failFiles.filter((f) => /(stateBox|S2\.empty)\("err", "Couldn/.test(bare(SRC[f])));
A("3: no failure box on the staff pages opens with Couldn't", couldnt.length === 0, couldnt);
["The Season 2 figures did not load", "The trades did not load", "This week did not load", "The awards did not load", "The import exceptions did not load", "The drop-in games did not load", "This game did not load", "The drop-in stats did not load"]
  .forEach((t) => A("3: a failed read says \"" + t + "\"", failFiles.some((f) => bare(SRC[f]).includes(t))));
A("3: no failure names a script file to a member", !allJs.includes("js/market.js loads"));

/* ---------- components-4: one sort arrow ---------- */
A("4: the sort arrow points down, and up when the column ascends", S2.sortIcon("desc").includes('class="sort-ic"') && S2.sortIcon("asc").includes('class="sort-ic up"') && S2.sortIcon().includes('aria-hidden="true"'));
A("4: its look is one rule in ui.css, and it turns over for ascending", count(uiBare, "\n.sort-ic {") === 1 && /\.sort-ic\.up \{[^}]*rotate\(180deg\)/.test(uiBare) && !pageCss.includes(".sort-ic"));
const sorters = ["pages/league", "pages/control", "pages/profile", "pages/camp", "pages/tradebuild"].filter((f) => !bare(SRC[f]).includes("S2.sortIcon"));
A("4: the five pages with a sorted table draw the kit's arrow", sorters.length === 0, sorters);
A("4: no page types an arrow into a heading or draws one in CSS", holders(/[\u2191\u2193]/, ["pages/league", "pages/control", "pages/profile", "pages/camp", "pages/tradebuild"]).length === 0 && !pageCss.includes(".lg-sort") && !/aria-sort[^{]*::after/.test(pageCss));
A("4: a table's heading has one weight", !/\.lg-tbl thead th \{[^}]*font:/.test(pageCss) && /\.td-st th \{[^}]*600/.test(pageCss));

/* ---------- components-6: the action first, Cancel after it ---------- */
const gd = bare(SRC["pages/gamedesk"]);
[["m-go", "m-cancel"], ["res-save", "res-cancel"], ["ff-go", "ff-cancel"]].forEach(([go, cancel]) => {
  const at = (k) => Math.max(gd.indexOf('data-gd="' + k + '"'), gd.indexOf('data-act="' + k + '"')), a = at(go), b = at(cancel);
  A("6: on the Game desk " + go + " comes before " + cancel, a > 0 && b > a && b - a < 600, [a, b]);
});

/* ---------- components-7: one breadcrumb (the navigation package's) ---------- */
A("7: every trail is S2.crumbs", ["pages/desk", "pages/profile", "pages/today"].every((f) => bare(SRC[f]).includes("S2.crumbs(")) && !/<nav class="[^"]*crumb/.test(allJs.replace(block(core, "  S2.crumbs = function"), "")));

/* ---------- components-9: one busy button ---------- */
const mk = () => { const at = {}; return { dataset: {}, innerHTML: "<b>Save</b>", disabled: false, at, setAttribute(k, v) { at[k] = v; }, removeAttribute(k) { delete at[k]; }, set textContent(v) { this.innerHTML = esc(v); } }; };
let b = mk(); S2.busyBtn(b, true, "Filing");
A("9: a busy button is disabled, marked aria-busy and says what it is doing", b.disabled === true && b.at["aria-busy"] === "true" && b.innerHTML === "Filing" && b.dataset.idle === "<b>Save</b>");
S2.busyBtn(b, false);
A("9: and it takes its own words back when the answer lands", b.disabled === false && !("aria-busy" in b.at) && b.innerHTML === "<b>Save</b>" && !("idle" in b.dataset));
b = mk(); S2.busyBtn(b, true);
A("9: with no words given it says Saving", b.innerHTML === "Saving\u2026");
S2.busyBtn(null, true);
A("9: the Staff Desk's helper is the kit's", bare(SRC["pages/desk"]).includes("var busyBtn = S2.busyBtn;") && !bare(SRC["pages/desk"]).includes("function busyBtn("));
A("9: the busy look is one rule in ui.css and no page scopes its own", uiBare.includes('.btn[aria-busy="true"] { opacity: .7; }') && uiBare.includes('[aria-busy="true"] { cursor: progress; }') && !/aria-busy[^{]*\{/.test(pageCss),
  (pageCss.match(/[^\n]*aria-busy[^{\n]*\{/g) || []).slice(0, 3));

/* ---------- components-10: one tinted notice box ---------- */
A("10: .callout is declared once, with its warn and loss colors", count(uiBare, "\n.callout {") === 1 && uiBare.includes("\n.callout.warn {") && uiBare.includes("\n.callout.loss {") && !pageCss.includes(".callout {"));
[["control", ".cc-callout-s", "margin: 14px 0;"], ["desk", ".dk-warnbar", "margin: 12px 16px 10px;"], ["bidding", ".bd-stale", "max-width: 62ch;"], ["bidding", ".bd-say", "display: grid; gap: 8px; justify-items: start;"]]
  .forEach(([f, sel, decl]) => A("10: " + sel + " keeps only its place on the page", rule(bare(CSS[f]), sel) === sel + " { " + decl + " }", rule(bare(CSS[f]), sel)));
A("10: the three pages wear it", count(bare(SRC["pages/control"]), 'class="callout warn cc-callout-s"') === 3 && count(gd, 'class="callout warn dk-warnbar') === 2
  && bare(SRC["pages/bidding"]).includes("callout warn bd-stale") && bare(SRC["pages/bidding"]).includes("callout loss bd-say"));

/* ---------- components-12: one hint that a wide table scrolls ---------- */
const box = (sw, cw, sl) => { const cls = {}; return { scrollWidth: sw, clientWidth: cw, scrollLeft: sl, cls, classList: { toggle(c, on) { cls[c] = !!on; } } }; };
let e = box(900, 400, 0);
A("12: a box wider than its frame fades its right edge, and says it overflows", S2.edges(e) === true && e.cls["x-more"] === true && e.cls["x-slid"] === false);
e = box(900, 400, 200);
A("12: slid part way it marks both", S2.edges(e) === true && e.cls["x-more"] === true && e.cls["x-slid"] === true);
e = box(900, 400, 500);
A("12: at the end the fade leaves", S2.edges(e) === true && e.cls["x-more"] === false && e.cls["x-slid"] === true);
e = box(400, 400, 0);
A("12: a box that fits has neither, and a missing box is not an error", S2.edges(e) === false && e.cls["x-more"] === false && e.cls["x-slid"] === false && S2.edges(null) === false);
A("12: the fade is one rule for every wide table and scroll box, and print drops it",
  uiBare.includes(".tbl-wrap.x-more:not(:focus-visible), .sbox.x-more:not(:focus-visible)") && /@media print \{ \.x-more \{[^}]*mask-image: none !important/.test(uiBare));
A("12: the kit watches every .tbl-wrap, from the scroll and from a repaint", core.includes('if (b.classList.contains("tbl-wrap")) S2.edges(b);') && core.includes("wraps.forEach(xeWatch)"));
const oldEdges = [".lg-tw.lg-more", "lg-slid", "td-more", "td-slid", "is-clipped"].filter((c) => allJs.includes(c) || pageCss.includes(c));
A("12: the three page copies of the hint are gone", oldEdges.length === 0, oldEdges);
A("12: the league table, the race table and the desk's views ask the kit", bare(SRC["pages/league"]).includes("S2.edges(wrap);") && bare(SRC["pages/today"]).includes("var over = S2.edges(box);") && bare(SRC["pages/desk"]).includes("S2.edges(w)"));

/* ---------- components-13: a drop-in table's row header ---------- */
const pu = bare(SRC["pages/pickups"]);
A("13: a drop-in row's first cell is its header", count(pu, '<th scope="row">') >= 3, count(pu, '<th scope="row">'));
A("13: and it stays in view while the row scrolls, on an opaque ground", /\.pu-tbl tbody th\[scope="row"\], \.pu-side tbody th\[scope="row"\] \{[^}]*position: sticky[^}]*background: var\(--canvas\)/.test(bare(CSS.pickups)));

/* ---------- components-15: one row of buttons ---------- */
const rowSel = ".acts, .empty-acts, .fl-actions, .hqx-actions, .hqx-plan-acts, .dk-actions, .cc-sh-acts, .lg-sheet-acts, .pu-acts";
A("15: the row of buttons under a form is one rule with one gap", rule(uiBare, rowSel) === rowSel + " { display: flex; flex-wrap: wrap; gap: 8px; }", rule(uiBare, rowSel));
const rows = ["fl-actions", "hqx-actions", "hqx-plan-acts", "dk-actions", "cc-sh-acts", "lg-sheet-acts", "pu-acts", "td-btns", "cp-cta", "lg-cta", "lg-dr-acts"];
const reflex = rows.filter((c) => new RegExp("\\." + c + " \\{[^}]*(display: flex|gap:)").test(pageCss));
A("15: no page writes that row again: each keeps only the room above it", reflex.length === 0, reflex);

/* ---------- components-17: one group heading ---------- */
const voice = ".label-h, .nav-h, .side-h, .cc-col-h, .hqx-group-h";
A("17: the sentence case group heading is one rule", rule(uiBare, voice) === voice + " { font: 600 .8125rem/1.3 var(--font); letter-spacing: -0.003em; color: var(--muted); }", rule(uiBare, voice));
A("17: no page gives a group heading its own type", !/\.(side-h|nav-h|cc-col-h|hqx-group-h)[^{,]*\{[^}]*font:/.test(pageCss));
const caps = jsFiles.filter((f) => /<(h[2-6]|legend)[^>]*class="t-cap/.test(bare(SRC[f])));
A("17: no heading or legend speaks in the caption's small capitals", caps.length === 0, caps);
A("17: the caption voice is left only where it is a caption (a column head, an inline tag)", count(allJs, '"t-cap') + count(allJs, "t-cap ") <= 5, count(allJs, "t-cap"));
A("17: the Staff Desk's group headings wear it", count(bare(SRC["pages/desk"]), 'class="label-h') >= 18 && count(bare(SRC["pages/control"]), 'class="label-h') >= 7, [count(bare(SRC["pages/desk"]), 'class="label-h'), count(bare(SRC["pages/control"]), 'class="label-h')]);

/* ---------- components-18: one section head ---------- */
const sh = S2.secHead({ kicker: "The lots", id: "bdLotsH", h: "Six <lots>", p: "A line", pid: "bdLadder", copyId: "c1", cls: "bd-lots-h", href: "#/rulebook?rule=S2.6", link: "Rule S2.6" });
A("18: the section head carries an id for its copy and for its sentence, for a page that repaints one in place",
  sh === '<div class="sec-head bd-lots-h"><div class="copy" id="c1"><span class="kicker">The lots</span><h2 class="d-2" id="bdLotsH">Six &lt;lots&gt;</h2><p id="bdLadder">A line</p></div>' +
    '<a class="arrow" href="#/rulebook?rule=S2.6"><span>Rule S2.6</span><svg data-ic="chev"></svg></a></div>', sh);
A("18: S2.secHead.copy is that head's copy alone", S2.secHead.copy({ kicker: "Form", id: "pfFormH", h: "No games yet.", copyId: "pfFormHd" }) === '<div class="copy" id="pfFormHd"><span class="kicker">Form</span><h2 class="d-2" id="pfFormH">No games yet.</h2></div>');
A("18: a caller's own markup still goes through (kh, hh), at the level and size asked",
  S2.secHead({ kh: "<b>K</b>", hh: "<i>H</i>", lvl: 3, sm: true, focus: true }) === '<div class="sec-head"><div class="copy"><span class="kicker"><b>K</b></span><h3 class="d-2 sec-h-sm" tabindex="-1"><i>H</i></h3></div></div>');
A("18: a profile's copy and Team HQ's head are the kit's", bare(SRC["pages/profile"]).includes("var headCopy = S2.secHead.copy;") && /function head\(o\) \{[^\n]*\n    return S2\.secHead\(\{/.test(SRC["pages/hq"]));
const handHeads = jsFiles.filter((f) => f !== "core" && /class="sec-head[^"]*"><div class="copy"/.test(bare(SRC[f])));
A("18: only the Control Center's survey head is still written by hand", handHeads.join() === "pages/control", handHeads);
A("18: the copy's min-width is set once", /\.sec-head \.copy \{[^}]*min-width: 0/.test(uiBare) && !/\.(cp-sh|lg-sh|pfx-head) \.copy \{ min-width: 0/.test(pageCss));

/* ---------- components-19: one page that is only a state ---------- */
const ps = S2.pageState("Bid <room>", "It did not load.", { role: "alert", id: "w", reveal: true, acts: "<a>x</a>" });
A("19: a page that is only a state wears the site's page header",
  ps === '<header class="hero page-state reveal"><h1 class="d-1">Bid &lt;room&gt;</h1><p class="lede-l" id="w" role="alert">It did not load.</p><div class="acts"><a>x</a></div></header>', ps);
A("19: with nothing asked it is the headline and the sentence", S2.pageState("Opening", "One line") === '<header class="hero page-state"><h1 class="d-1">Opening</h1><p class="lede-l">One line</p></header>');
const oldHeads = jsFiles.filter((f) => /class="page-head[^>]*><h1 class="t-large"/.test(bare(SRC[f])) || /<h1 class="t-large">/.test(bare(SRC[f])));
A("19: no page draws the old app title for a failure or a wait", oldHeads.length === 0, oldHeads);
A("19: the seven states go through it", count(bare(core), "S2.pageState(") === 5 && bare(SRC["pages/bidding"]).includes('S2.pageState("Bid room"') && bare(SRC["pages/desk"]).includes('S2.pageState("Staff Desk"'), count(bare(core), "S2.pageState("));
A("19: the case page still swaps its own header when a guest must sign in", core.includes('root.querySelector(".page-state")') && core.includes('id: "caseWhere", role: "status", acts:'));

/* ---------- components-20: one search box, one plain label ---------- */
A("20: the search box is the kit's .search, and the pages' copy is gone", count(uiBare, "\n.search {") === 1 && !pageCss.includes(".lg-search") && !allJs.includes("lg-search"));
const searches = ["pages/league", "pages/hq", "pages/desk"].filter((f) => !bare(SRC[f]).includes('<label class="search"><span class="sr">'));
A("20: every search with no label on screen is that box, named for a screen reader", searches.length === 0, searches);
A("20: the plain field label is one rule", uiBare.includes(".field label, .field-l, label.field > span:first-child { font: 500 .8125rem/1 var(--font); color: var(--muted); }") && !pageCss.includes(".cc-flabel") && !allJs.includes("cc-flabel"));

/* ---------- components-24: one flat staff panel ---------- */
const flat = ".card.flat, .list.flat, .dk .card, .dk-panel, .cc-list";
A("24: the flat panel is one rule", rule(uiBare, flat) === flat + " { border-radius: var(--r-sm); box-shadow: none; }", rule(uiBare, flat));
A("24: the Staff Desk and the Control Center do not write it again", !/\.dk \.card, \.dk-panel \{/.test(pageCss) && !/\.cc-list \{ box-shadow/.test(pageCss));
A("24: the desk's bare lists are flat", count(bare(SRC["pages/desk"]), 'class="list flat"') === 2 && count(bare(SRC["pages/deskav"]), 'class="list flat"') === 1 && !/class="list"/.test(bare(SRC["pages/desk"]) + bare(SRC["pages/deskav"])));

/* ---------- components-25: one arrow link ---------- */
A("25: the arrow link escapes its address, keeps the caller's label markup and takes extra attributes",
  S2.arrow('#/a?b="c"', "<b>Go</b>", ' data-pane="x"') === '<a class="arrow" href="#/a?b=&quot;c&quot;" data-pane="x"><span><b>Go</b></span><svg data-ic="chev"></svg></a>', S2.arrow('#/a?b="c"', "<b>Go</b>", ' data-pane="x"'));
const helpers = ["pages/camp", "pages/control", "pages/desk", "pages/hq", "pages/league", "pages/profile", "pages/today", "pages/tradebuild"]
  .filter((f) => !/function arrow(Link)?\([^)]*\) \{ return S2\.arrow\(/.test(bare(SRC[f])));
A("25: the eight page helpers are one line over the kit's", helpers.length === 0, helpers);
const handArrows = jsFiles.filter((f) => f !== "core" && /<a class="arrow" href/.test(bare(SRC[f])));
A("25: no page writes a plain arrow link by hand", handArrows.length === 0, handArrows);
A("25: a profile's award links are escaped once, by the kit", bare(SRC["pages/profile"]).includes("return arrow(l[0], l[1]); }") && !bare(SRC["pages/profile"]).includes("arrow(esc("));

/* ---------- motion-8: the power ranking bars ---------- */
const bars = /\.lg-part-bar i", li\)[\s\S]{0,200}?duration: (\d+), delay: k \* (\d+)/.exec(SRC["pages/league"]) || [];
A("motion-8: the fifth bar lands inside the 600ms entrance budget", bars.length === 3 && +bars[1] + 4 * +bars[2] <= 600, bars.slice(1));

/* ---------- what v6.02 unified stays unified (tools/polish-v602.test.cjs holds the detail) ---------- */
A("the kit still loads before the pages that use it", R("src/s2/demo.html").indexOf("css/ui.css") > 0 && R("src/s2/demo.html").indexOf("css/ui.css") < R("src/s2/demo.html").indexOf("css/league.css"));

const me = fs.readFileSync(__filename, "utf8");
A("no em or en dash in this file", !/[\u2013\u2014]/.test(me));

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL " + n + " PASSED");
process.exit(fail ? 1 : 0);
